// Relayer configuration. Environment variables only; addresses can also come from the
// deployment record written by the Foundry deploy script.

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { getAddress, type Address, type Hex } from "viem";
import { AEVUM_IDENTITY_REGISTRY, TUSD8 } from "@unseen/core";

export interface RelayerConfig {
  port: number;
  rpcUrl: string;
  chainId: number;
  relayerKey: Hex;
  token: Address;
  announcer: Address;
  registry: Address;
  unseenPay: Address;
  identity: Address;
  fromBlock: bigint;
  explorer: string;
  /** Largest single payment the relayer will submit, in token base units. */
  maxPayment: bigint;
  corsOrigins: string[];
  /** Requests per minute per client IP. */
  rateLimitPerMinute: number;
  receiptTimeoutMs: number;
}

export class ConfigError extends Error {}

type Env = Record<string, string | undefined>;

function deploymentRecord(env: Env): Record<string, string> {
  const path = env.UNSEEN_DEPLOYMENTS ?? resolve(import.meta.dirname, "../../../contracts/deployments/aevum-testnet.json");
  if (!existsSync(path)) return {};
  return JSON.parse(readFileSync(path, "utf8"));
}

function need(env: Env, key: string, fallback?: string): string {
  const v = env[key] ?? fallback;
  if (!v) throw new ConfigError(`missing ${key}`);
  return v;
}

export function loadConfig(env: Env = process.env): RelayerConfig {
  const dep = deploymentRecord(env);
  const key = need(env, "RELAYER_PRIVATE_KEY");
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new ConfigError("RELAYER_PRIVATE_KEY must be 0x + 64 hex digits");
  const addr = (k: string, d?: string) => getAddress(need(env, k, d));
  return {
    port: Number(env.PORT ?? 8787),
    rpcUrl: need(env, "AEVUM_RPC_URL", "https://rpc-test.qday.info"),
    chainId: Number(env.CHAIN_ID ?? dep.chainId ?? 44005),
    relayerKey: key as Hex,
    token: addr("TOKEN_ADDRESS", dep.token ?? TUSD8.address),
    announcer: addr("ANNOUNCER_ADDRESS", dep.announcer),
    registry: addr("REGISTRY_ADDRESS", dep.registry),
    unseenPay: addr("UNSEEN_PAY_ADDRESS", dep.unseenPay),
    identity: addr("IDENTITY_ADDRESS", dep.identity ?? AEVUM_IDENTITY_REGISTRY),
    fromBlock: BigInt(env.START_BLOCK ?? dep.startBlock ?? 0),
    explorer: env.EXPLORER_URL ?? "https://explorer-test.qday.info",
    maxPayment: BigInt(env.MAX_PAYMENT_UNITS ?? 1_000_000_000), // 1,000 tUSD8 at 6 decimals
    corsOrigins: (env.CORS_ORIGINS ?? "http://localhost:3000").split(",").map((s) => s.trim()).filter(Boolean),
    rateLimitPerMinute: Number(env.RATE_LIMIT_PER_MINUTE ?? 30),
    receiptTimeoutMs: Number(env.RECEIPT_TIMEOUT_MS ?? 90_000),
  };
}
