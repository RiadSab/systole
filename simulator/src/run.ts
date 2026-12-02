// Runs 60 simulated days of blood-unit traffic in Casablanca-Settat.
//
// Usage: start `anvil` and MongoDB (`docker compose up -d`), then `npm run simulate`.
//
// The simulator plays the AMSD directly: it deploys the contract and registers the
// institutions. Then it starts the three institution servers and makes every
// institution step over HTTP, as staff apps would. It also moves anvil's clock.
// The contract address and a few example unit IDs go to ../portal/public/deployment.json.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createTestClient,
  createWalletClient,
  http,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { actors, bloodGroupWeights, Component, DAY_SECONDS, scenario, shelfLife, type ComponentId } from "./morocco.js";
import { call, post, startServer, type InstitutionServer } from "./servers.js";

const RPC_URL = process.env.RPC_URL ?? "http://127.0.0.1:8545";
const ANVIL_MNEMONIC = "test test test test test test test test test test test junk";
const deploymentFile = resolve(import.meta.dirname, "../../portal/public/deployment.json");

const artifact = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../../contracts/out/BloodLedger.sol/BloodLedger.json"), "utf8"),
) as { abi: Abi; bytecode: { object: Hex } };
const abi = artifact.abi;

// Names the servers accept, in contract enum order.
const componentNames = ["RedCells", "Platelets", "Plasma"];
const bloodGroupNames = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];

// ------------------------------------------------------------------ chain clients

const transport = http(RPC_URL);
const publicClient = createPublicClient({ chain: foundry, transport });
const testClient = createTestClient({ chain: foundry, mode: "anvil", transport });

const accountAt = (index: number) => mnemonicToAccount(ANVIL_MNEMONIC, { addressIndex: index });
const amsd = createWalletClient({ account: accountAt(actors.amsd.index), chain: foundry, transport });
const outsider = accountAt(actors.outsider.index);
const address = {
  centre: accountAt(actors.centre.index).address,
  chu: accountAt(actors.chu.index).address,
  clinic: accountAt(actors.clinic.index).address,
};

let centre: InstitutionServer;
let chu: InstitutionServer;
let clinic: InstitutionServer;

// ------------------------------------------------------------------ deterministic choices

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Unit IDs now come from the centre's server; the seed only drives who does what.
const random = mulberry32(scenario.seed);

function pickWeighted(weights: number[]): number {
  let r = random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return weights.length - 1;
}

// ------------------------------------------------------------------ local mirror of the ledger

type Fate = "transfuse" | "damaged" | "divert";

interface LocalUnit {
  id: Hex;
  component: ComponentId;
  expiresAt: number;
  /** The sender stays holder while a unit is in transit. */
  holder: Address;
  inTransitTo?: Address;
  /** Delivered to the clinic but never signed for, so it stays in transit on the record. */
  stuck?: boolean;
  /** Refused by the recipient and back at the sender, who must now account for it. */
  returned?: boolean;
  open: boolean;
  /** Only for units at the clinic: what it will do, and on which day. */
  clinicPlan?: { fate: Fate; day: number };
}

const units = new Map<Hex, LocalUnit>();
const examples: Record<string, Hex> = {};
let fakeRefs = 0;
const fakeRef = (prefix: string) => `${prefix}-FAKE-${String(++fakeRefs).padStart(5, "0")}`;

async function now(): Promise<number> {
  return Number((await publicClient.getBlock()).timestamp);
}

// ------------------------------------------------------------------ daily steps

async function collectDonations(today: number): Promise<LocalUnit[]> {
  const collected: LocalUnit[] = [];
  for (let d = 0; d < scenario.donationsPerDay; d++) {
    const group = pickWeighted(bloodGroupWeights);
    const donorRef = fakeRef("DONOR");
    const components: ComponentId[] = [Component.RedCells];
    if (random() < scenario.plasmaShare) components.push(Component.Plasma);
    if (random() < scenario.plateletShare) components.push(Component.Platelets);

    for (const component of components) {
      const { unitId } = await post(centre, "/units", {
        component: componentNames[component],
        bloodGroup: bloodGroupNames[group],
        donorRef,
      });
      // The server sets expiry from chain time a moment later; this local copy is close enough.
      const unit: LocalUnit = {
        id: unitId,
        component,
        expiresAt: today + shelfLife[component],
        holder: address.centre,
        open: true,
      };
      units.set(unit.id, unit);
      collected.push(unit);
    }
  }
  return collected;
}

async function ship(collected: LocalUnit[]) {
  for (const unit of collected) {
    if (unit.component === Component.Plasma && random() >= scenario.plasmaShippedShare) continue;
    const to = random() < scenario.chuShare ? address.chu : address.clinic;
    await post(centre, `/units/${unit.id}/dispatch`, { to });
    unit.inTransitTo = to;
  }
}

/** Recipients sign for what arrived, or refuse it. The clinic leaves some deliveries unsigned. */
async function receive(day: number) {
  for (const unit of units.values()) {
    if (!unit.inTransitTo || unit.stuck) continue;
    if (unit.inTransitTo === address.chu) {
      if (random() < scenario.chuRejectRate) {
        await post(chu, `/units/${unit.id}/rejection`);
        unit.returned = true;
        examples.rejectedByChu ??= unit.id;
      } else {
        await post(chu, `/units/${unit.id}/receipt`);
        unit.holder = address.chu;
      }
      unit.inTransitTo = undefined;
    } else if (unit.inTransitTo === address.clinic) {
      if (random() < scenario.clinicUnsignedShare) {
        unit.stuck = true;
        examples.unsignedAtClinic ??= unit.id;
        continue;
      }
      await post(clinic, `/units/${unit.id}/receipt`);
      unit.holder = address.clinic;
      unit.inTransitTo = undefined;
      const r = random();
      const fate: Fate =
        r < scenario.clinicTransfusedShare
          ? "transfuse"
          : r < scenario.clinicTransfusedShare + scenario.clinicDamagedShare
            ? "damaged"
            : "divert";
      unit.clinicPlan = { fate, day: day + 1 + Math.floor(random() * 2) };
    }
  }
}

/** The CHU uses what it holds, and discards expired units honestly. */
async function chuDay(today: number) {
  for (const unit of units.values()) {
    if (!unit.open || unit.holder !== address.chu) continue;
    if (today >= unit.expiresAt) {
      await post(chu, `/units/${unit.id}/discard`, { reason: "Expired" });
      unit.open = false;
      examples.expiredAtChu ??= unit.id;
    } else if (random() < scenario.chuDailyUse[unit.component]) {
      await post(chu, `/units/${unit.id}/transfusion`, { patientFileRef: fakeRef("PATIENT") });
      unit.open = false;
      examples.transfusedAtChu ??= unit.id;
    } else if (random() < scenario.chuDamagedRate) {
      await post(chu, `/units/${unit.id}/discard`, { reason: "Damaged" });
      unit.open = false;
    }
  }
}

/**
 * The clinic records a few transfusions, writes many units off as "damaged",
 * and records nothing at all for the rest: those bags left the record.
 */
async function clinicDay(day: number) {
  for (const unit of units.values()) {
    if (!unit.open || unit.holder !== address.clinic || !unit.clinicPlan) continue;
    const { fate, day: planned } = unit.clinicPlan;
    if (planned > day) continue;
    if (fate === "transfuse") {
      await post(clinic, `/units/${unit.id}/transfusion`, { patientFileRef: fakeRef("PATIENT") });
      unit.open = false;
    } else if (fate === "damaged") {
      await post(clinic, `/units/${unit.id}/discard`, { reason: "Damaged" });
      unit.open = false;
      examples.damagedAtClinic ??= unit.id;
    } else {
      examples.divertedAtClinic ??= unit.id;
    }
    unit.clinicPlan = undefined;
  }
}

/** The centre discards refused deliveries and units that expired in its own fridge. */
async function centreDay(today: number) {
  for (const unit of units.values()) {
    if (!unit.open || unit.inTransitTo || unit.holder !== address.centre) continue;
    if (unit.returned) {
      await post(centre, `/units/${unit.id}/discard`, { reason: "Damaged" });
      unit.open = false;
    } else if (today >= unit.expiresAt) {
      await post(centre, `/units/${unit.id}/discard`, { reason: "Expired" });
      unit.open = false;
    }
  }
}

// ------------------------------------------------------------------ cheating attempts

/** Sends a step that should be refused, and prints the server's answer. */
async function expectRefused(label: string, server: InstitutionServer, path: string, body: object = {}) {
  const r = await call(server, path, body);
  if (r.ok) {
    console.log(`  !! accepted (unexpected): ${label}`);
    process.exitCode = 1;
  } else {
    console.log(`  refused   ${label}  ->  ${r.status} ${r.data.error}`);
  }
}

async function tryToCheat(today: number) {
  console.log(`\nDay ${scenario.cheatDay}: attempts to rewrite the record`);
  const atClinic = [...units.values()].find((u) => u.open && u.holder === address.clinic && today < u.expiresAt);
  const atChu = [...units.values()].find((u) => u.open && u.holder === address.chu);
  const unsigned = [...units.values()].find((u) => u.stuck);
  if (atClinic) {
    await expectRefused("clinic marks a fresh unit as expired", clinic, `/units/${atClinic.id}/discard`, {
      reason: "Expired",
    });
    await expectRefused("clinic sends a unit to an unregistered buyer", clinic, `/units/${atClinic.id}/dispatch`, {
      to: outsider.address,
    });
  }
  if (atChu) {
    await expectRefused("clinic claims a transfusion of a CHU unit", clinic, `/units/${atChu.id}/transfusion`, {
      patientFileRef: fakeRef("PATIENT"),
    });
  }
  if (unsigned) {
    await expectRefused("clinic transfuses a unit it never signed for", clinic, `/units/${unsigned.id}/transfusion`, {
      patientFileRef: fakeRef("PATIENT"),
    });
    await expectRefused("CHU signs for a delivery addressed to the clinic", chu, `/units/${unsigned.id}/receipt`);
  }

  // The outsider has no institution server, so it calls the contract directly.
  try {
    await publicClient.simulateContract({
      address: contractAddress,
      abi,
      functionName: "collect",
      args: [`0x${"ab".repeat(32)}`, Component.RedCells, 0, BigInt(today + shelfLife[Component.RedCells])],
      account: outsider,
    });
    console.log("  !! accepted (unexpected): outsider registers a fake bag");
    process.exitCode = 1;
  } catch (err) {
    const revert = err instanceof BaseError ? err.walk((e) => e instanceof ContractFunctionRevertedError) : null;
    const reason = revert instanceof ContractFunctionRevertedError ? revert.data?.errorName : String(err);
    console.log(`  refused   outsider registers a fake bag  ->  ${reason}`);
  }
  console.log();
}

// ------------------------------------------------------------------ main

let contractAddress: Address;

function writeDeployment(chainId: number, deployBlock: number) {
  const deployment = { chainId, rpcUrl: RPC_URL, address: contractAddress, deployBlock, examples };
  mkdirSync(dirname(deploymentFile), { recursive: true });
  writeFileSync(deploymentFile, JSON.stringify(deployment, null, 2) + "\n");
}

async function main() {
  const chainId = await publicClient.getChainId().catch(() => {
    throw new Error(`No chain at ${RPC_URL}. Start anvil first.`);
  });

  const hash = await amsd.deployContract({ abi, bytecode: artifact.bytecode.object });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  contractAddress = receipt.contractAddress!;
  console.log(`BloodLedger deployed at ${contractAddress} (block ${receipt.blockNumber})`);

  for (const key of ["centre", "chu", "clinic"] as const) {
    const actor = actors[key];
    await amsd.writeContract({
      address: contractAddress,
      abi,
      functionName: "registerInstitution",
      args: [address[key], actor.role, actor.name],
    });
    console.log(`  registered ${actor.name} -> ${address[key]}`);
  }

  // The servers read the contract address from this file when they start.
  writeDeployment(chainId, Number(receipt.blockNumber));
  centre = await startServer("centre", 4001, actors.centre.name);
  chu = await startServer("chu", 4002, actors.chu.name);
  clinic = await startServer("clinic", 4003, actors.clinic.name);
  console.log("  institution servers running on ports 4001-4003\n");

  for (let day = 1; day <= scenario.days; day++) {
    const today = await now();
    const collected = await collectDonations(today);
    await ship(collected);
    await receive(day);
    await chuDay(today);
    await clinicDay(day);
    await centreDay(today);
    if (day === scenario.cheatDay) await tryToCheat(today);
    if (day % 10 === 0) console.log(`day ${day}: ${units.size} units recorded`);

    await testClient.increaseTime({ seconds: DAY_SECONDS });
    await testClient.mine({ blocks: 1 });
  }

  writeDeployment(chainId, Number(receipt.blockNumber));
  console.log("\nExample unit IDs to look up in the portal:");
  for (const [label, id] of Object.entries(examples)) console.log(`  ${label.padEnd(18)} ${id}`);
  console.log(`\nWrote ${deploymentFile}`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => {
    for (const server of [centre, chu, clinic]) server?.process.kill();
  });
