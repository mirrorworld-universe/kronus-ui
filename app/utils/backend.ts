// Client for kronus-backend, the indexer and API that mirror every Squads account on Sonic.
// The UI reads from it instead of making dozens of RPC calls per page. It is a convenience, not a
// source of truth: before a member signs anything, the UI re-reads the account from chain and
// compares it with what the backend showed (verifyOnChain).
import type { Connection } from "@solana/web3.js";
import { PublicKey } from "@solana/web3.js";
import * as multisig from "@sqds/multisig";
import bs58 from "bs58";
import { $fetch } from "ofetch";
import { useWallet } from "solana-wallets-vue";
import type { IMultisig, IVault } from "~/types/squads";
import type { Network } from "~/utils/constants";
import { SQUADS_V4_PROGRAM_ID } from "~/utils/constants";
import { TransactionType, TransferAssetType } from "~/utils/schemas";

export const CHAIN_IDS: Record<Network, string> = { mainnet: "sonic-mainnet", testnet: "sonic-testnet" };

/** The backend's origin; empty means this site's own origin (API served under /v1). */
function apiBase(): string {
  return String(useRuntimeConfig().public.apiBase ?? "").replace(/\/+$/, "");
}
const chainUrl = (network: Network) => `${apiBase()}/v1/${CHAIN_IDS[network]}`;

// ---------- what the API returns (the parts the UI uses) ----------

export type ApiToken = { account: string; mint: string; program: string; amount: string; decimals: number; uiAmount: string };
export type ApiVault = {
  index: number; address: string; name: string | null; nameSetBy: string | null; nameSource: string | null;
  lamports: string | null; tokens: ApiToken[]; balancesAt: string | null;
};
export type ApiMember = { key: string; permissions: { mask: number; initiate: boolean; vote: boolean; execute: boolean } };
export type ApiMultisig = {
  address: string; name: string | null; description: string | null; nameSetBy: string | null; nameSource: string | null;
  warnings: string[]; createKey: string; configAuthority: string; autonomous: boolean; threshold: number; timeLock: number;
  transactionIndex: number; staleTransactionIndex: number; rentCollector: string | null; members: ApiMember[];
  vaults: ApiVault[]; pending: { active: number; approved: number };
};
export type ApiMessageAccount = { address: string | null; signer: boolean; writable: boolean; lookup?: { table: string; index: number } };
export type ApiInstruction = {
  programId: string | null; programIdIndex: number; accountIndexes: number[]; program: string | null; name: string | null;
  args: unknown; accounts: (ApiMessageAccount & { name: string | null })[]; data: string;
};
export type ApiMessage = {
  header: { numSigners: number; numWritableSigners: number; numWritableNonSigners: number };
  staticAccounts: number; accounts: ApiMessageAccount[]; instructions: ApiInstruction[];
  addressTableLookups: { table: string; writableIndexes: number[]; readonlyIndexes: number[]; resolved: boolean }[];
};
export type ApiEventRef = { signature: string; slot: number | null; blockTime: string | null; by: string | null };
export type ApiTransaction = {
  index: number; kind: "vault" | "config" | "batch" | null; status: string | null; stale: boolean; memo: string | null;
  note: null | { type?: string; description?: string | null; transferType?: string | null; assetType?: string | null; amount?: string | null; tokenMint?: string | null; by: string; offChain: true };
  transaction: null | {
    address: string; creator: string; vaultIndex: number | null; vaultAddress: string | null; message: ApiMessage | null;
    actions: unknown; dataSha256: string; closedAt: string | null;
  };
  proposal: null | {
    address: string; status: string; statusAt: string | null; approved: string[]; rejected: string[]; cancelled: string[];
    dataSha256: string; closedAt: string | null;
  };
  timeLockEndsAt: string | null;
  created: ApiEventRef | null;
  executed: ApiEventRef | null;
};

// ---------- reads ----------

const get = <T>(url: string) => $fetch<T>(url, { retry: 1, timeout: 20_000 });

export const kronusApi = {
  multisigsByMember: (network: Network, member: string) =>
    get<ApiMultisig[]>(`${chainUrl(network)}/members/${member}/multisigs`),

  multisig: (network: Network, address: string) => get<ApiMultisig>(`${chainUrl(network)}/multisigs/${address}`),

  /** The multisig that owns a vault (the UI's routes are keyed by the first vault's address). */
  async multisigByVault(network: Network, vault: string): Promise<ApiMultisig | null> {
    const found = await get<{ kind: string; multisig?: string }>(`${chainUrl(network)}/addresses/${vault}`).catch(() => null);
    if (!found?.multisig || found.kind !== "vault") return null;
    return kronusApi.multisig(network, found.multisig);
  },

  /** Newest first; `before` is exclusive. `full` returns complete messages. */
  transactions: (network: Network, address: string, o: { limit?: number; before?: number; status?: string; full?: boolean } = {}) => {
    const q = new URLSearchParams();
    if (o.limit) q.set("limit", String(o.limit));
    if (o.before) q.set("before", String(o.before));
    if (o.status) q.set("status", o.status);
    if (o.full) q.set("full", "1");
    return get<ApiTransaction[]>(`${chainUrl(network)}/multisigs/${address}/transactions?${q}`);
  },

  transaction: (network: Network, address: string, index: number) =>
    get<ApiTransaction & { events: unknown[] }>(`${chainUrl(network)}/multisigs/${address}/transactions/${index}`),

  /**
   * Re-reads the multisig, its newest transactions and any `indexes` given from chain (e.g. right
   * after a wallet action). Best effort: a failure only means the next indexer pass picks it up.
   */
  refresh: (network: Network, address: string, indexes: number[] = []) => {
    const q = new URLSearchParams(indexes.slice(0, 50).map(i => ["index", String(i)]));
    return $fetch<ApiMultisig>(`${chainUrl(network)}/multisigs/${address}/refresh?${q}`, { method: "POST" }).catch(() => null);
  },

  /** Whether the read-only assistant is set up on the API (it needs an Anthropic key there). */
  assistantStatus: () => get<{ enabled: boolean; model: string | null; readOnly: boolean }>(`${apiBase()}/v1/assistant`),

  /** Where the chat sends questions about one multisig. */
  assistantUrl: (network: Network, address: string) => `${chainUrl(network)}/multisigs/${address}/assistant`,
};

/** The multisig behind one of the app's routes (they are keyed by the first vault's address). */
export async function fetchMultisigByVault(network: Network, vault: string): Promise<IMultisig | null> {
  if (!vault || !isBase58Address(vault)) return null;
  const m = await kronusApi.multisigByVault(network, vault);
  return m ? toIMultisig(m) : null;
}

// ---------- signed writes (off-chain labels) ----------

function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

async function sha256HexBytes(data: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}
const sha256Hex = (text: string) => sha256HexBytes(new TextEncoder().encode(text));

/** The exact text the wallet signs; it must match the backend's writeMessage (docs/API.md there). */
async function writeMessage(c: { chain: string; multisig: string; action: string; payload: unknown; signer: string; issuedAt: string }) {
  return [
    "Kronus: approve an off-chain label change.",
    "This is not a transaction. It moves no funds and changes nothing on chain.",
    `Chain: ${c.chain}`,
    `Multisig: ${c.multisig}`,
    `Action: ${c.action}`,
    `Payload SHA-256: ${await sha256Hex(canonicalJson(c.payload))}`,
    `Signer: ${c.signer}`,
    `Issued at: ${c.issuedAt}`,
  ].join("\n");
}

/**
 * Asks the connected wallet to sign a plain-text message (not a transaction) and sends the labelled
 * change. The backend accepts it only from a current member of the multisig, once, within 5 minutes.
 */
async function signedWrite(network: Network, multisigAddress: string, method: "PUT" | "DELETE", path: string, action: string, payload: unknown) {
  const { publicKey, signMessage } = useWallet();
  if (!publicKey.value) throw new Error("Connect a wallet first.");
  if (!signMessage.value) throw new Error("This wallet can't sign messages, so it can't set labels.");
  const signer = publicKey.value.toBase58();
  const issuedAt = new Date().toISOString();
  const message = await writeMessage({ chain: CHAIN_IDS[network], multisig: multisigAddress, action, payload, signer, issuedAt });
  const signature = bs58.encode(await signMessage.value(new TextEncoder().encode(message)));
  try {
    return await $fetch(`${chainUrl(network)}/multisigs/${multisigAddress}${path}`, {
      method,
      body: { payload, signer, signature, issuedAt },
    });
  } catch (error) {
    throw new Error(apiErrorMessage(error), { cause: error });
  }
}

/** The backend's own error text ({ error }) when there is one, e.g. "signer is not a member". */
export function apiErrorMessage(error: unknown): string {
  const e = error as { data?: { error?: unknown }; message?: unknown };
  if (typeof e?.data?.error === "string") return e.data.error;
  return typeof e?.message === "string" ? e.message : String(error);
}

export const kronusLabels = {
  setProfile: (network: Network, ms: string, name: string, description?: string | null) =>
    signedWrite(network, ms, "PUT", "/profile", "profile", { name, description: description || null }),
  setVaultLabel: (network: Network, ms: string, index: number, name: string) =>
    signedWrite(network, ms, "PUT", `/vaults/${index}/label`, `vault-label:${index}`, { name }),
  setTransactionNote: (network: Network, ms: string, index: number, note: Record<string, unknown>) =>
    signedWrite(network, ms, "PUT", `/transactions/${index}`, `transaction-note:${index}`, note),
};

// ---------- shapes the existing components expect ----------

const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/** A BN-like number, as the SDK's decoded accounts carry (`.toNumber()`, `.toString()`). */
const bnLike = (n: number | string) => {
  const v = Number(n);
  return { toNumber: () => v, toString: () => String(n), toJSON: () => String(n), valueOf: () => v };
};

export function toIMultisig(m: ApiMultisig): IMultisig {
  const firstVault = m.vaults.find(v => v.index === 0)?.address
    ?? multisig.getVaultPda({ multisigPda: new PublicKey(m.address), index: 0, programId: SQUADS_V4_PROGRAM_ID })[0].toBase58();
  return {
    id: m.address,
    publicKey: m.address,
    createKey: m.createKey,
    firstVault,
    name: m.name ?? `Multisig ${shortAddress(m.address)}`,
    description: m.description,
    threshold: m.threshold,
    memberCount: m.members.length,
    voterCount: m.members.filter(member => member.permissions.vote).length,
    openProposals: (m.pending?.active ?? 0) + (m.pending?.approved ?? 0),
    creator: "",
    createdAt: null,
    updatedAt: null,
    labelled: m.name !== null,
    labelSetBy: m.nameSetBy,
    warnings: m.warnings,
    autonomous: m.autonomous,
    configAuthority: m.configAuthority,
    timeLock: m.timeLock,
    transactionIndex: m.transactionIndex,
    staleTransactionIndex: m.staleTransactionIndex,
  };
}

export function toIVaults(m: ApiMultisig): IVault[] {
  return m.vaults.map(v => ({
    multisigId: m.address,
    vaultIndex: v.index,
    publicKey: v.address,
    name: v.name ?? (v.index === 0 ? "Main account" : `Account ${v.index}`),
    createdAt: null,
    labelled: v.name !== null,
    labelSetBy: v.nameSetBy,
  }));
}

/** Statuses that can't change any more. */
const FINAL_STATUSES = new Set(["Executed", "Rejected", "Cancelled"]);

/** The compiled message, as the SDK decodes it from a VaultTransaction account, rebuilt from the API's copy. */
export function apiMessageToSdk(msg: ApiMessage) {
  return {
    ...msg.header,
    accountKeys: msg.accounts.slice(0, msg.staticAccounts).map(a => new PublicKey(a.address!)),
    instructions: msg.instructions.map(ix => ({
      programIdIndex: ix.programIdIndex,
      accountIndexes: new Uint8Array(ix.accountIndexes),
      data: hexToBytes(ix.data),
    })),
    addressTableLookups: msg.addressTableLookups.map(l => ({
      accountKey: new PublicKey(l.table),
      writableIndexes: new Uint8Array(l.writableIndexes),
      readonlyIndexes: new Uint8Array(l.readonlyIndexes),
    })),
  };
}

const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const TOKEN_PROGRAMS = new Set(["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"]);
const SETUP_PROGRAMS = new Set(["ComputeBudget111111111111111111111111111111", "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"]);

export type MessageTransfer = { assetType: TransferAssetType; raw: bigint; decimals: number | null; mint: string | null; from: string | null; to: string | null };

/**
 * The single SOL or token transfer a vault message makes (ignoring compute-budget and
 * create-token-account setup), read from the message itself rather than from anyone's note.
 * Addresses come only from the message's own account list, which verifyOnChain compares with
 * chain; anything that goes through a lookup table isn't read. Returns null for anything else.
 */
export function readTransfer(msg: ApiMessage): MessageTransfer | null {
  const key = (i: number | undefined) => (i !== undefined && i < msg.staticAccounts ? msg.accounts[i]?.address ?? null : null);
  const main = msg.instructions.filter(ix => !SETUP_PROGRAMS.has(key(ix.programIdIndex) ?? ""));
  if (main.length !== 1) return null;
  const ix = main[0]!;
  const program = key(ix.programIdIndex);
  const data = hexToBytes(ix.data);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const account = (n: number) => key(ix.accountIndexes[n]);
  if (program === SYSTEM_PROGRAM && data.length === 12 && view.getUint32(0, true) === 2) {
    return { assetType: TransferAssetType.SOL, raw: view.getBigUint64(4, true), decimals: 9, mint: null, from: account(0), to: account(1) };
  }
  if (program && TOKEN_PROGRAMS.has(program)) {
    if (data[0] === 12 && data.length === 10) { // TransferChecked: source, mint, destination, owner
      return { assetType: TransferAssetType.SPL, raw: view.getBigUint64(1, true), decimals: data[9]!, mint: account(1), from: account(0), to: account(2) };
    }
    if (data[0] === 3 && data.length === 9) { // Transfer: source, destination, owner (no mint or decimals)
      return { assetType: TransferAssetType.SPL, raw: view.getBigUint64(1, true), decimals: null, mint: null, from: account(0), to: account(1) };
    }
  }
  return null;
}

/**
 * The SDK-shaped objects the transactions table and the approve/execute buttons were written for,
 * built from one API call instead of two RPC calls per transaction. `proposal` and `transaction` are
 * null when the account is closed (or, for `transaction`, isn't a vault transaction), as an RPC read
 * would return; `__status` is what to show then.
 */
export function toTransactionQueryResult(multisigAddress: string, t: ApiTransaction) {
  const multisigPda = new PublicKey(multisigAddress);
  const index = BigInt(t.index);
  const transactionPda = multisig.getTransactionPda({ multisigPda, index, programId: SQUADS_V4_PROGRAM_ID });
  const proposalPda = multisig.getProposalPda({ multisigPda, transactionIndex: index, programId: SQUADS_V4_PROGRAM_ID });
  const keys = (list: string[]) => list.map(k => new PublicKey(k));

  const proposal = t.proposal && !t.proposal.closedAt
    ? {
        multisig: multisigPda,
        transactionIndex: bnLike(t.index),
        status: { __kind: t.proposal.status, timestamp: bnLike(t.proposal.statusAt ? Math.floor(Date.parse(t.proposal.statusAt) / 1000) : 0) },
        bump: 0,
        approved: keys(t.proposal.approved),
        rejected: keys(t.proposal.rejected),
        cancelled: keys(t.proposal.cancelled),
      }
    : null;

  const msg = t.transaction?.message;
  const transaction = t.transaction && msg && t.kind === "vault" && !t.transaction.closedAt
    ? {
        multisig: multisigPda,
        creator: new PublicKey(t.transaction.creator),
        index: bnLike(t.index),
        bump: 0,
        vaultIndex: t.transaction.vaultIndex ?? 0,
        vaultBump: 0,
        ephemeralSignerBumps: new Uint8Array(),
        message: apiMessageToSdk(msg),
      }
    : null;

  // Without a live proposal: a final status we know is final; otherwise "Closed" if the accounts were
  // closed (the last status we saw may be out of date), or "None" if no proposal was ever made.
  const lastStatus = t.executed ? "Executed" : t.proposal?.status ?? null;
  const __status = proposal
    ? proposal.status.__kind
    : lastStatus && FINAL_STATUSES.has(lastStatus)
      ? lastStatus
      : t.proposal || t.transaction?.closedAt || !t.transaction
        ? "Closed"
        : "None";

  return {
    transactionPda,
    proposalPda,
    proposal: proposal as unknown as multisig.generated.Proposal | null,
    transaction: transaction as unknown as multisig.generated.VaultTransaction | null,
    index,
    __metadata: metadataFor(t),
    __status,
    /** Everything the backend knows about this transaction (stale flag, memo, who created/executed it, hashes). */
    __backend: t,
  };
}

/**
 * Type, amount and mint come from the message. The proposer's note (unverified) only fills in what a
 * plain token transfer doesn't carry (mint, decimals); summarizeTransaction says when a shown amount came from it.
 */
export type TransactionMetadata = {
  type: TransactionType;
  description?: string;
  assetType?: TransferAssetType;
  amount?: number;
  tokenMint?: string;
  /** Source and destination as the message names them (token accounts for SPL). */
  from?: string | null;
  to?: string | null;
  /** The amount in base units, exactly as in the message. */
  raw?: string;
  /** Decimals as the message states them (SOL and checked token transfers); a plain token transfer has none. */
  decimals?: number;
};

function metadataFor(t: ApiTransaction): TransactionMetadata {
  const description = t.memo ?? t.note?.description ?? undefined;
  if (t.kind === "config") return { type: TransactionType.Settings, description };
  if (t.kind === "batch") return { type: TransactionType.Batch, description };
  const transfer = t.kind === "vault" && t.transaction?.message ? readTransfer(t.transaction.message) : null;
  if (!transfer) return { type: TransactionType.Arbitrary, description };
  const noteAmount = t.note?.amount !== undefined && t.note?.amount !== null ? Number(t.note.amount) : undefined;
  const amount = transfer.decimals !== null ? Number(transfer.raw) / 10 ** transfer.decimals : noteAmount;
  return {
    type: TransactionType.Send,
    description,
    assetType: transfer.assetType,
    amount,
    tokenMint: transfer.mint ?? t.note?.tokenMint ?? undefined,
    from: transfer.from,
    to: transfer.to,
    raw: transfer.raw.toString(),
    decimals: transfer.decimals ?? undefined,
  };
}

function hexToBytes(hex: string) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
const bytesToHex = (b: ArrayLike<number>) => Array.from(b, x => x.toString(16).padStart(2, "0")).join("");

type CompiledMessage = ReturnType<typeof apiMessageToSdk>;
type AnyCompiledMessage = {
  [K in keyof CompiledMessage]: K extends "instructions"
    ? { programIdIndex: number; accountIndexes: ArrayLike<number>; data: ArrayLike<number> }[]
    : K extends "addressTableLookups"
      ? { accountKey: PublicKey; writableIndexes: ArrayLike<number>; readonlyIndexes: ArrayLike<number> }[]
      : CompiledMessage[K];
};

/** One string per message: two messages give the same string only if every field is equal. */
function messageFingerprint(m: AnyCompiledMessage) {
  return JSON.stringify([
    m.numSigners, m.numWritableSigners, m.numWritableNonSigners,
    m.accountKeys.map(k => k.toBase58()),
    m.instructions.map(ix => [ix.programIdIndex, Array.from(ix.accountIndexes), bytesToHex(ix.data)]),
    m.addressTableLookups.map(l => [l.accountKey.toBase58(), Array.from(l.writableIndexes), Array.from(l.readonlyIndexes)]),
  ]);
}

// ---------- check against chain before signing ----------

/**
 * Re-reads transaction `index` and its proposal from the RPC right before a member signs, at the
 * addresses the app derives itself (never ones the backend names).
 * - Vault transaction: decodes the on-chain message and requires it to equal the message this page
 *   showed, which is where amounts and recipients are read from.
 * - Config or batch transaction (the page doesn't decode these): requires the account bytes to
 *   match the backend's hash, so nothing changed since the page loaded.
 * Returns the live proposal (null if there is none), so the caller acts on chain state.
 */
export async function verifyOnChain(connection: Connection, multisigAddress: string, index: number | bigint, shown: ApiTransaction) {
  const multisigPda = new PublicKey(multisigAddress);
  const i = BigInt(index);
  const [transactionPda] = multisig.getTransactionPda({ multisigPda, index: i, programId: SQUADS_V4_PROGRAM_ID });
  const [proposalPda] = multisig.getProposalPda({ multisigPda, transactionIndex: i, programId: SQUADS_V4_PROGRAM_ID });
  const [txInfo, proposalInfo] = await connection.getMultipleAccountsInfo([transactionPda, proposalPda], "confirmed");
  const changed = `Transaction #${i} changed on chain since this page loaded. Refresh and review it again before signing.`;

  if (!txInfo) throw new Error(`Transaction #${i} no longer exists on chain. Refresh the page.`);
  if (!txInfo.owner.equals(SQUADS_V4_PROGRAM_ID)) throw new Error(`Transaction #${i} is not a Squads account. Don't sign.`);
  const shownMessage = shown.kind === "vault" ? shown.transaction?.message : null;
  if (shownMessage) {
    let onchain: multisig.generated.VaultTransaction;
    try {
      [onchain] = multisig.accounts.VaultTransaction.fromAccountInfo(txInfo);
    } catch {
      throw new Error(changed);
    }
    if (
      !onchain.multisig.equals(multisigPda)
      || BigInt(onchain.index.toString()) !== i
      || onchain.vaultIndex !== (shown.transaction!.vaultIndex ?? 0)
      || messageFingerprint(onchain.message as unknown as AnyCompiledMessage) !== messageFingerprint(apiMessageToSdk(shownMessage))
    ) {
      throw new Error(`Transaction #${i} on chain is not what this page shows. Don't sign it; refresh and review it again.`);
    }
  } else if (!shown.transaction || (await sha256HexBytes(new Uint8Array(txInfo.data))) !== shown.transaction.dataSha256) {
    throw new Error(changed);
  }

  let proposal: multisig.generated.Proposal | null = null;
  if (proposalInfo) {
    if (!proposalInfo.owner.equals(SQUADS_V4_PROGRAM_ID)) throw new Error(`The proposal for #${i} is not a Squads account. Don't sign.`);
    [proposal] = multisig.accounts.Proposal.fromAccountInfo(proposalInfo);
  }
  return { proposal, status: proposal ? proposal.status.__kind : "None" };
}

export const isBase58Address = (s: string) => {
  try {
    return bs58.decode(s).length === 32;
  } catch {
    return false;
  }
};

export { FINAL_STATUSES };
