import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  http,
  type Abi,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { config } from "./config.js";

const artifactFile = resolve(import.meta.dirname, "../../contracts/out/BloodLedger.sol/BloodLedger.json");
export const abi = JSON.parse(readFileSync(artifactFile, "utf8")).abi as Abi;

/** This institution's key. Only this server signs for it. */
export const account = privateKeyToAccount(config.privateKey);

const transport = http(config.rpcUrl);
export const publicClient = createPublicClient({ chain: foundry, transport });
const walletClient = createWalletClient({ account, chain: foundry, transport });

const contract = { address: config.contractAddress, abi };

let queue: Promise<unknown> = Promise.resolve();

/** Anvil mines a few ms after returning the hash, so the receipt is asked for this often. */
const RECEIPT_POLL_MS = 20;
const RECEIPT_TIMEOUT_MS = 60_000;

/**
 * Asks for the receipt by hash until the transaction is in a block. viem's waitForTransactionReceipt
 * watches block numbers instead, and can miss a receipt on anvil: when the new block number shows up
 * a moment before its receipt does, it waits for a next block that may never come.
 */
async function receiptOf(hash: Hex) {
  const deadline = Date.now() + RECEIPT_TIMEOUT_MS;
  for (;;) {
    const receipt = await publicClient.getTransactionReceipt({ hash }).catch(() => null);
    if (receipt) return receipt;
    if (Date.now() > deadline) throw new Error(`No receipt for ${hash} after ${RECEIPT_TIMEOUT_MS / 1000} s`);
    await new Promise((resolve) => setTimeout(resolve, RECEIPT_POLL_MS));
  }
}

/**
 * Dry-runs the call, then signs and sends it and waits for its block.
 * Transactions go out one at a time so two requests never use the same nonce.
 */
export function send(functionName: string, args: unknown[]) {
  const run = async () => {
    const { request } = await publicClient.simulateContract({ ...contract, functionName, args, account });
    const txHash = await walletClient.writeContract(request);
    const receipt = await receiptOf(txHash);
    return { txHash, block: Number(receipt.blockNumber) };
  };
  const result = queue.then(run, run);
  queue = result.catch(() => {});
  return result;
}

export function read(functionName: string, args: unknown[]) {
  return publicClient.readContract({ ...contract, functionName, args });
}

export function events(eventName: string, args: Record<string, unknown>) {
  return publicClient.getContractEvents({ ...contract, eventName, args, fromBlock: 0n });
}

/** The contract's error name (for example "NotHolder") if the call reverted. */
export function revertName(err: unknown) {
  if (!(err instanceof BaseError)) return undefined;
  const revert = err.walk((e) => e instanceof ContractFunctionRevertedError);
  return revert instanceof ContractFunctionRevertedError ? revert.data?.errorName : undefined;
}
