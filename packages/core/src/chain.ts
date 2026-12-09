// Everything Unseen reads from Aevum: contract addresses, ABIs, chunked log scans and lookups.
// Uses viem. Every address comes from config, so the same code runs on a local fork.

import {
  createPublicClient,
  http,
  parseAbi,
  parseAbiItem,
  defineChain,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { SCHEME_ID } from "./erc8441.ts";
import { TUSD8 } from "./authorization.ts";
import type { OnChainAnnouncement } from "./disclosure.ts";

export const aevumTestnet = defineChain({
  id: 44005,
  name: "QDay Aevum Testnet",
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc-test.qday.info"] } },
  blockExplorers: { default: { name: "QDay Explorer", url: "https://explorer-test.qday.info" } },
  testnet: true,
});

export interface UnseenConfig {
  rpcUrl: string;
  chainId: number;
  token: Address;
  announcer: Address;
  registry: Address;
  unseenPay: Address;
  /** ERC-8004 identity registry on Aevum. */
  identity: Address;
  /** First block worth scanning (the announcer's deployment block). */
  fromBlock: bigint;
  explorer: string;
}

export const AEVUM_IDENTITY_REGISTRY = "0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b" as Address;

/** The starter kit's guidance: Aevum RPC log queries stay within 1,000 blocks. */
export const LOG_CHUNK = 1000n;

export const announcerAbi = parseAbi([
  "event Announcement(uint256 indexed schemeId, address indexed stealthAddress, address indexed caller, bytes ephemeralPubKey, bytes metadata)",
  "function announce(uint256 schemeId, address stealthAddress, bytes ephemeralPubKey, bytes metadata)",
]);

export const registryAbi = parseAbi([
  "function stealthMetaAddressOf(address registrant, uint256 schemeId) view returns (bytes)",
  "function nonceOf(address registrant) view returns (uint256)",
  "function registerKeys(uint256 schemeId, bytes stealthMetaAddress)",
  "function registerKeysOnBehalf(address registrant, uint256 schemeId, bytes signature, bytes stealthMetaAddress)",
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
  "event StealthMetaAddressSet(address indexed registrant, uint256 indexed schemeId, bytes stealthMetaAddress)",
]);

export const unseenPayAbi = parseAbi([
  "function pay(address from, uint256 value, uint256 validAfter, uint256 validBefore, address stealthAddress, bytes ephemeralPubKey, bytes metadata, uint8 v, bytes32 r, bytes32 s)",
  "function commitment(address stealthAddress, bytes ephemeralPubKey, bytes metadata) pure returns (bytes32)",
  "function token() view returns (address)",
  "function announcer() view returns (address)",
  "error ZeroStealthAddress()",
  "error BadEphemeralPubKeyLength(uint256 length)",
  "error EmptyMetadata()",
  "error TokenTransferFailed()",
]);

export const tokenAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
  "function receiveWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
  "function cancelAuthorization(address authorizer, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

export const identityAbi = parseAbi([
  "function ownerOf(uint256 agentId) view returns (address)",
  "function getAgentWallet(uint256 agentId) view returns (address)",
  "function tokenURI(uint256 agentId) view returns (string)",
]);

const announcementEvent = parseAbiItem(
  "event Announcement(uint256 indexed schemeId, address indexed stealthAddress, address indexed caller, bytes ephemeralPubKey, bytes metadata)",
);
const transferEvent = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
/** keccak256("Transfer(address,address,uint256)") */
export const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

export function makeClient(cfg: Pick<UnseenConfig, "rpcUrl" | "chainId">): PublicClient {
  return createPublicClient({
    chain: { ...aevumTestnet, id: cfg.chainId, rpcUrls: { default: { http: [cfg.rpcUrl] } } },
    transport: http(cfg.rpcUrl, { retryCount: 3, retryDelay: 400, timeout: 20_000 }),
  }) as PublicClient;
}

/** Yield [from, to] ranges of at most LOG_CHUNK blocks. */
export function* chunks(from: bigint, to: bigint, size = LOG_CHUNK): Generator<[bigint, bigint]> {
  for (let a = from; a <= to; a += size) {
    const b = a + size - 1n;
    yield [a, b > to ? to : b];
  }
}

/**
 * Read scheme-3 announcements made by UnseenPay. Filtering on `caller` matters: anyone can
 * announce, and every announcement costs a scanner one ML-KEM decapsulation, so trusting only
 * the contract that also moved the money keeps spam from slowing scans down.
 */
export async function fetchAnnouncements(
  client: PublicClient,
  cfg: Pick<UnseenConfig, "announcer" | "unseenPay">,
  fromBlock: bigint,
  toBlock: bigint,
  onChunk?: (done: bigint, total: bigint) => void,
): Promise<OnChainAnnouncement[]> {
  const out: OnChainAnnouncement[] = [];
  const total = toBlock - fromBlock + 1n;
  for (const [a, b] of chunks(fromBlock, toBlock)) {
    const logs = await client.getLogs({
      address: cfg.announcer,
      event: announcementEvent,
      args: { schemeId: BigInt(SCHEME_ID), caller: cfg.unseenPay },
      fromBlock: a,
      toBlock: b,
    });
    for (const l of logs) {
      out.push({
        schemeId: Number(l.args.schemeId),
        stealthAddress: l.args.stealthAddress!,
        caller: l.args.caller!,
        ephemeralPubKey: l.args.ephemeralPubKey!,
        metadata: l.args.metadata!,
        txHash: l.transactionHash!,
        blockNumber: l.blockNumber!,
      });
    }
    onChunk?.(b - fromBlock + 1n, total);
  }
  return out;
}

export async function announcementInTx(
  client: PublicClient,
  cfg: Pick<UnseenConfig, "announcer" | "unseenPay">,
  txHash: Hex,
  stealthAddress: Address,
): Promise<OnChainAnnouncement | undefined> {
  const receipt = await client.getTransactionReceipt({ hash: txHash });
  const logs = await client.getLogs({
    address: cfg.announcer,
    event: announcementEvent,
    args: { stealthAddress, caller: cfg.unseenPay },
    fromBlock: receipt.blockNumber,
    toBlock: receipt.blockNumber,
  });
  const l = logs.find((x) => x.transactionHash === txHash);
  if (!l) return undefined;
  return {
    schemeId: Number(l.args.schemeId),
    stealthAddress: l.args.stealthAddress!,
    caller: l.args.caller!,
    ephemeralPubKey: l.args.ephemeralPubKey!,
    metadata: l.args.metadata!,
    txHash,
    blockNumber: l.blockNumber!,
  };
}

/** tUSD8 moved into `to` in one transaction, and who it came from (the payer, through UnseenPay). */
export async function paymentDetails(
  client: PublicClient,
  cfg: Pick<UnseenConfig, "token" | "unseenPay">,
  txHash: Hex,
  to: Address,
): Promise<{ amount: bigint; payer?: Address; timestamp: number; blockNumber: bigint }> {
  const receipt = await client.getTransactionReceipt({ hash: txHash });
  let amount = 0n;
  let payer: Address | undefined;
  for (const log of receipt.logs) {
    // tUSD8 also emits AuthorizationUsed(address indexed, bytes32 indexed) with three topics and
    // no data, so match the Transfer signature, not just the topic count.
    if (log.address.toLowerCase() !== cfg.token.toLowerCase() || log.topics[0] !== TRANSFER_TOPIC || log.topics.length !== 3) continue;
    const from = ("0x" + log.topics[1]!.slice(26)) as Address;
    const dst = ("0x" + log.topics[2]!.slice(26)) as Address;
    const value = BigInt(log.data);
    if (dst.toLowerCase() === to.toLowerCase()) amount += value;
    if (dst.toLowerCase() === cfg.unseenPay.toLowerCase()) payer = from;
  }
  const block = await client.getBlock({ blockNumber: receipt.blockNumber });
  return { amount, payer, timestamp: Number(block.timestamp), blockNumber: receipt.blockNumber };
}

/** All tUSD8 transfers out of a set of addresses within a range: used to rebuild leak-guard history. */
export async function transfersFrom(
  client: PublicClient,
  token: Address,
  froms: Address[],
  fromBlock: bigint,
  toBlock: bigint,
): Promise<{ from: Address; to: Address; value: bigint; txHash: Hex }[]> {
  if (froms.length === 0) return [];
  const out: { from: Address; to: Address; value: bigint; txHash: Hex }[] = [];
  for (const [a, b] of chunks(fromBlock, toBlock)) {
    const logs = await client.getLogs({ address: token, event: transferEvent, args: { from: froms }, fromBlock: a, toBlock: b });
    for (const l of logs) out.push({ from: l.args.from!, to: l.args.to!, value: l.args.value!, txHash: l.transactionHash! });
  }
  return out;
}

export async function balanceOf(client: PublicClient, token: Address, who: Address): Promise<bigint> {
  return client.readContract({ address: token, abi: tokenAbi, functionName: "balanceOf", args: [who] });
}

export async function metaAddressOf(client: PublicClient, registry: Address, registrant: Address): Promise<Hex> {
  return client.readContract({
    address: registry,
    abi: registryAbi,
    functionName: "stealthMetaAddressOf",
    args: [registrant, BigInt(SCHEME_ID)],
  });
}

export interface AgentProfile {
  agentId: bigint;
  owner: Address;
  wallet: Address;
  name?: string;
  description?: string;
  image?: string;
}

/** Resolve an ERC-8004 agent number to its wallet and its public card. */
export async function resolveAgent(client: PublicClient, identity: Address, agentId: bigint): Promise<AgentProfile> {
  const owner = await client.readContract({ address: identity, abi: identityAbi, functionName: "ownerOf", args: [agentId] });
  let wallet = owner;
  try {
    const w = await client.readContract({ address: identity, abi: identityAbi, functionName: "getAgentWallet", args: [agentId] });
    if (w && w !== "0x0000000000000000000000000000000000000000") wallet = w;
  } catch {
    // older registries have no agent-wallet field; the owner is the payee
  }
  const profile: AgentProfile = { agentId, owner, wallet };
  try {
    const uri = await client.readContract({ address: identity, abi: identityAbi, functionName: "tokenURI", args: [agentId] });
    const card = parseAgentCard(uri);
    if (card) Object.assign(profile, card);
  } catch {
    // a missing card is fine; the payer still sees the verified wallet
  }
  return profile;
}

export function parseAgentCard(uri: string): { name?: string; description?: string; image?: string } | undefined {
  const prefix = "data:application/json;base64,";
  if (!uri.startsWith(prefix)) return undefined;
  try {
    const bin = atob(uri.slice(prefix.length));
    const json = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    return {
      name: typeof json.name === "string" ? json.name : undefined,
      description: typeof json.description === "string" ? json.description : undefined,
      image: typeof json.image === "string" ? json.image : undefined,
    };
  } catch {
    return undefined;
  }
}

export function explorerTx(cfg: Pick<UnseenConfig, "explorer">, hash: string): string {
  return `${cfg.explorer.replace(/\/$/, "")}/tx/${hash}`;
}

export function explorerAddress(cfg: Pick<UnseenConfig, "explorer">, addr: string): string {
  return `${cfg.explorer.replace(/\/$/, "")}/address/${addr}`;
}

export const DEFAULT_TOKEN = TUSD8.address;
