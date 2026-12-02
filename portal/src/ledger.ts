// Reads the whole public history from the chain's event logs. No server, no database:
// any node that serves the chain is enough.

import { createPublicClient, http, parseAbi, type Address, type Hex } from "viem";

export const ledgerEvents = parseAbi([
  "event InstitutionRegistered(address indexed institution, uint8 role, string name)",
  "event Collected(bytes32 indexed unitId, address indexed centre, uint8 component, uint8 bloodGroup, uint64 expiresAt, uint64 at)",
  "event Dispatched(bytes32 indexed unitId, address indexed from, address indexed to, uint64 at)",
  "event Received(bytes32 indexed unitId, address indexed from, address indexed to, uint64 at)",
  "event Rejected(bytes32 indexed unitId, address indexed from, address indexed to, uint64 at)",
  "event Transfused(bytes32 indexed unitId, address indexed hospital, uint64 at)",
  "event Discarded(bytes32 indexed unitId, address indexed holder, uint8 reason, uint64 at)",
]);

export const roleNames = ["None", "Blood centre", "Hospital"];
export const componentNames = ["Red cells", "Platelets", "Plasma"];
export const bloodGroupNames = ["O+", "O−", "A+", "A−", "B+", "B−", "AB+", "AB−"];
export const discardReasonNames = ["Expired", "Damaged", "Failed test", "Other"];
export const DISCARD_EXPIRED = 0;
/** A delivery not signed for within this time is shown as stuck. */
export const TRANSIT_GRACE_SECONDS = 24 * 3600;

export interface Deployment {
  chainId: number;
  rpcUrl: string;
  address: Address;
  deployBlock: number;
  examples: Record<string, Hex>;
}

export interface Institution {
  address: Address;
  name: string;
  role: number;
}

/** Where a step sits on the chain: its time, block and transaction. */
interface Proof {
  at: number;
  block: bigint;
  tx: Hex;
}

export type Step =
  | (Proof & { kind: "collected"; by: Address })
  | (Proof & { kind: "dispatched"; from: Address; to: Address })
  | (Proof & { kind: "received"; from: Address; to: Address })
  | (Proof & { kind: "rejected"; from: Address; to: Address })
  | (Proof & { kind: "transfused"; by: Address })
  | (Proof & { kind: "discarded"; by: Address; reason: number });

export interface Unit {
  id: Hex;
  component: number;
  bloodGroup: number;
  collectedAt: number;
  expiresAt: number;
  /** The sender stays holder while a unit is in transit. */
  holder: Address;
  /** Set while in transit: who must sign for it, and since when. */
  recipient?: Address;
  dispatchedAt?: number;
  status: "available" | "in-transit" | "transfused" | "discarded";
  steps: Step[];
}

export interface Ledger {
  deployment: Deployment;
  now: number;
  latestBlock: bigint;
  institutions: Map<Address, Institution>;
  units: Map<Hex, Unit>;
}

const key = (a: string) => a.toLowerCase() as Address & Hex;

export async function loadLedger(): Promise<Ledger> {
  const response = await fetch("/deployment.json", { cache: "no-store" });
  if (!response.ok) throw new Error("No deployment.json found. Run the simulator first.");
  const deployment = (await response.json()) as Deployment;

  const client = createPublicClient({ transport: http(deployment.rpcUrl) });
  const [logs, block] = await Promise.all([
    client.getContractEvents({
      address: deployment.address,
      abi: ledgerEvents,
      fromBlock: BigInt(deployment.deployBlock),
      toBlock: "latest",
    }),
    client.getBlock(),
  ]);

  const institutions = new Map<Address, Institution>();
  const units = new Map<Hex, Unit>();

  // Logs arrive in chain order, so replaying them rebuilds the current state.
  for (const log of logs) {
    const block = log.blockNumber;
    const tx = log.transactionHash;
    switch (log.eventName) {
      case "InstitutionRegistered": {
        const { institution, role, name } = log.args;
        institutions.set(key(institution!), { address: key(institution!), role: role!, name: name! });
        break;
      }
      case "Collected": {
        const a = log.args;
        units.set(key(a.unitId!), {
          id: key(a.unitId!),
          component: a.component!,
          bloodGroup: a.bloodGroup!,
          collectedAt: Number(a.at),
          expiresAt: Number(a.expiresAt),
          holder: key(a.centre!),
          status: "available",
          steps: [{ kind: "collected", at: Number(a.at), block, tx, by: key(a.centre!) }],
        });
        break;
      }
      case "Dispatched":
      case "Received":
      case "Rejected": {
        const a = log.args;
        const unit = units.get(key(a.unitId!))!;
        const step = { at: Number(a.at), block, tx, from: key(a.from!), to: key(a.to!) };
        if (log.eventName === "Dispatched") {
          unit.status = "in-transit";
          unit.recipient = step.to;
          unit.dispatchedAt = step.at;
          unit.steps.push({ kind: "dispatched", ...step });
        } else {
          unit.status = "available";
          if (log.eventName === "Received") unit.holder = step.to;
          unit.recipient = undefined;
          unit.dispatchedAt = undefined;
          unit.steps.push({ kind: log.eventName === "Received" ? "received" : "rejected", ...step });
        }
        break;
      }
      case "Transfused": {
        const a = log.args;
        const unit = units.get(key(a.unitId!))!;
        unit.status = "transfused";
        unit.steps.push({ kind: "transfused", at: Number(a.at), block, tx, by: key(a.hospital!) });
        break;
      }
      case "Discarded": {
        const a = log.args;
        const unit = units.get(key(a.unitId!))!;
        unit.status = "discarded";
        unit.steps.push({ kind: "discarded", at: Number(a.at), block, tx, by: key(a.holder!), reason: a.reason! });
        break;
      }
    }
  }

  return { deployment, now: Number(block.timestamp), latestBlock: block.number, institutions, units };
}

export function normaliseUnitId(input: string): Hex | null {
  const value = input.trim().toLowerCase();
  const hex = value.startsWith("0x") ? value : `0x${value}`;
  return /^0x[0-9a-f]{64}$/.test(hex) ? (hex as Hex) : null;
}

export function isOverdue(unit: Unit, now: number) {
  return unit.status === "available" && unit.expiresAt <= now;
}

/** Dispatched but not signed for (or refused) within the grace period. */
export function isStuck(unit: Unit, now: number) {
  return unit.status === "in-transit" && now - unit.dispatchedAt! > TRANSIT_GRACE_SECONDS;
}

export function daysBetween(from: number, to: number) {
  return Math.floor((to - from) / 86_400);
}

export function institutionName(ledger: Ledger, address: Address) {
  return ledger.institutions.get(key(address))?.name ?? `Unregistered ${address.slice(0, 10)}…`;
}

export function formatDate(seconds: number) {
  return new Date(seconds * 1000).toLocaleDateString("fr-MA", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDay(seconds: number) {
  return new Date(seconds * 1000).toLocaleDateString("fr-MA", { day: "2-digit", month: "short" });
}

export function formatDateTime(seconds: number) {
  return new Date(seconds * 1000).toLocaleString("fr-MA", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function shortId(id: Hex) {
  return `${id.slice(0, 10)}…${id.slice(-6)}`;
}
