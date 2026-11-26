// Runs 60 simulated days of blood-unit traffic in Casablanca-Settat against a local anvil chain.
//
// Usage: start `anvil` in another terminal, then `npm run simulate`.
// The contract address and a few example unit IDs are written to
// ../portal/public/deployment.json for the citizen portal.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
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
  type WalletClient,
} from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import {
  actors,
  bloodGroupWeights,
  Component,
  DAY_SECONDS,
  DiscardReason,
  scenario,
  shelfLife,
  type ComponentId,
} from "./morocco.js";

const here = dirname(fileURLToPath(import.meta.url));
const RPC_URL = process.env.RPC_URL ?? "http://127.0.0.1:8545";
const ANVIL_MNEMONIC = "test test test test test test test test test test test junk";

const artifact = JSON.parse(
  readFileSync(resolve(here, "../../contracts/out/BloodLedger.sol/BloodLedger.json"), "utf8"),
) as { abi: Abi; bytecode: { object: Hex } };
const abi = artifact.abi;

// ------------------------------------------------------------------ clients

const transport = http(RPC_URL);
const publicClient = createPublicClient({ chain: foundry, transport });
const testClient = createTestClient({ chain: foundry, mode: "anvil", transport });

function wallet(index: number): WalletClient & { address: Address } {
  const account = mnemonicToAccount(ANVIL_MNEMONIC, { addressIndex: index });
  const client = createWalletClient({ account, chain: foundry, transport });
  return Object.assign(client, { address: account.address });
}

const amsd = wallet(actors.amsd.index);
const centre = wallet(actors.centre.index);
const chu = wallet(actors.chu.index);
const clinic = wallet(actors.clinic.index);
const outsider = wallet(actors.outsider.index);

// ------------------------------------------------------------------ deterministic randomness

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = mulberry32(scenario.seed);

/** A real deployment would use a cryptographic random source; a seed keeps runs repeatable. */
function randomUnitId(): Hex {
  let hex = "0x";
  for (let i = 0; i < 32; i++) hex += Math.floor(random() * 256).toString(16).padStart(2, "0");
  return hex as Hex;
}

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
let contract: Address;

async function send(from: WalletClient & { address: Address }, functionName: string, args: unknown[]) {
  await from.writeContract({
    address: contract,
    abi,
    functionName,
    args,
    account: from.account!,
    chain: foundry,
  });
}

async function now(): Promise<number> {
  const block = await publicClient.getBlock();
  return Number(block.timestamp);
}

// ------------------------------------------------------------------ daily steps

async function collectDonations(today: number): Promise<LocalUnit[]> {
  const collected: LocalUnit[] = [];
  for (let d = 0; d < scenario.donationsPerDay; d++) {
    const group = pickWeighted(bloodGroupWeights);
    const components: ComponentId[] = [Component.RedCells];
    if (random() < scenario.plasmaShare) components.push(Component.Plasma);
    if (random() < scenario.plateletShare) components.push(Component.Platelets);

    for (const component of components) {
      const id = randomUnitId();
      const expiresAt = today + shelfLife[component];
      await send(centre, "collect", [id, component, group, BigInt(expiresAt)]);
      const unit: LocalUnit = { id, component, expiresAt, holder: centre.address, open: true };
      units.set(id, unit);
      collected.push(unit);
    }
  }
  return collected;
}

async function ship(collected: LocalUnit[]) {
  for (const unit of collected) {
    if (unit.component === Component.Plasma && random() >= scenario.plasmaShippedShare) continue;
    const to = random() < scenario.chuShare ? chu : clinic;
    await send(centre, "dispatch", [unit.id, to.address]);
    unit.inTransitTo = to.address;
  }
}

/** Recipients sign for what arrived, or refuse it. The clinic leaves some deliveries unsigned. */
async function receive(day: number) {
  for (const unit of units.values()) {
    if (!unit.inTransitTo || unit.stuck) continue;
    if (unit.inTransitTo === chu.address) {
      if (random() < scenario.chuRejectRate) {
        await send(chu, "rejectDelivery", [unit.id]);
        unit.returned = true;
        examples.rejectedByChu ??= unit.id;
      } else {
        await send(chu, "confirmReceipt", [unit.id]);
        unit.holder = chu.address;
      }
      unit.inTransitTo = undefined;
    } else if (unit.inTransitTo === clinic.address) {
      if (random() < scenario.clinicUnsignedShare) {
        unit.stuck = true;
        examples.unsignedAtClinic ??= unit.id;
        continue;
      }
      await send(clinic, "confirmReceipt", [unit.id]);
      unit.holder = clinic.address;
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
    if (!unit.open || unit.holder !== chu.address) continue;
    if (today >= unit.expiresAt) {
      await send(chu, "discard", [unit.id, DiscardReason.Expired]);
      unit.open = false;
      examples.expiredAtChu ??= unit.id;
    } else if (random() < scenario.chuDailyUse[unit.component]) {
      await send(chu, "transfuse", [unit.id]);
      unit.open = false;
      examples.transfusedAtChu ??= unit.id;
    } else if (random() < scenario.chuDamagedRate) {
      await send(chu, "discard", [unit.id, DiscardReason.Damaged]);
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
    if (!unit.open || unit.holder !== clinic.address || !unit.clinicPlan) continue;
    const { fate, day: planned } = unit.clinicPlan;
    if (planned > day) continue;
    if (fate === "transfuse") {
      await send(clinic, "transfuse", [unit.id]);
      unit.open = false;
    } else if (fate === "damaged") {
      await send(clinic, "discard", [unit.id, DiscardReason.Damaged]);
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
    if (!unit.open || unit.inTransitTo || unit.holder !== centre.address) continue;
    if (unit.returned) {
      await send(centre, "discard", [unit.id, DiscardReason.Damaged]);
      unit.open = false;
    } else if (today >= unit.expiresAt) {
      await send(centre, "discard", [unit.id, DiscardReason.Expired]);
      unit.open = false;
    }
  }
}

// ------------------------------------------------------------------ cheating attempts

async function expectRejected(label: string, from: WalletClient & { address: Address }, fn: string, args: unknown[]) {
  try {
    await publicClient.simulateContract({ address: contract, abi, functionName: fn, args, account: from.account! });
    console.log(`  !! accepted (unexpected): ${label}`);
    process.exitCode = 1;
  } catch (err) {
    const revert = err instanceof BaseError ? err.walk((e) => e instanceof ContractFunctionRevertedError) : null;
    const reason = revert instanceof ContractFunctionRevertedError ? revert.data?.errorName : String(err);
    console.log(`  rejected  ${label}  ->  ${reason}`);
  }
}

async function tryToCheat(today: number) {
  console.log(`\nDay ${scenario.cheatDay}: direct attempts to rewrite the record`);
  const atClinic = [...units.values()].find((u) => u.open && u.holder === clinic.address && today < u.expiresAt);
  const atChu = [...units.values()].find((u) => u.open && u.holder === chu.address);
  const unsigned = [...units.values()].find((u) => u.stuck);
  if (atClinic) {
    await expectRejected("clinic marks a fresh unit as expired", clinic, "discard", [atClinic.id, DiscardReason.Expired]);
    await expectRejected("clinic sends a unit to an unregistered buyer", clinic, "dispatch", [atClinic.id, outsider.address]);
  }
  if (atChu) {
    await expectRejected("clinic claims a transfusion of a CHU unit", clinic, "transfuse", [atChu.id]);
  }
  if (unsigned) {
    await expectRejected("clinic transfuses a unit it never signed for", clinic, "transfuse", [unsigned.id]);
    await expectRejected("CHU signs for a delivery addressed to the clinic", chu, "confirmReceipt", [unsigned.id]);
  }
  await expectRejected("outsider registers a fake bag", outsider, "collect", [
    randomUnitId(),
    Component.RedCells,
    0,
    BigInt(today + shelfLife[Component.RedCells]),
  ]);
  console.log();
}

// ------------------------------------------------------------------ main

async function main() {
  const chainId = await publicClient.getChainId().catch(() => {
    throw new Error(`No chain at ${RPC_URL}. Start anvil first.`);
  });

  const hash = await amsd.deployContract({ abi, bytecode: artifact.bytecode.object, account: amsd.account!, chain: foundry });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  contract = receipt.contractAddress!;
  console.log(`BloodLedger deployed at ${contract} (block ${receipt.blockNumber})`);

  for (const key of ["centre", "chu", "clinic"] as const) {
    const actor = actors[key];
    const account = { centre, chu, clinic }[key];
    await send(amsd, "registerInstitution", [account.address, actor.role, actor.name]);
    console.log(`  registered ${actor.name} -> ${account.address}`);
  }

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

  const deployment = {
    chainId,
    rpcUrl: RPC_URL,
    address: contract,
    deployBlock: Number(receipt.blockNumber),
    examples,
  };
  const out = resolve(here, "../../portal/public/deployment.json");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(deployment, null, 2) + "\n");

  console.log("\nExample unit IDs to look up in the portal:");
  for (const [label, id] of Object.entries(examples)) console.log(`  ${label.padEnd(18)} ${id}`);
  console.log(`\nWrote ${out}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
