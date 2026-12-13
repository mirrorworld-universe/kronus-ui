import type { TransactionMetadata } from "~/utils/backend";
import { TransactionType, TransferAssetType } from "./schemas";
import type { FormattedTokenBalanceWithPrice } from "~/utils/token-balances";

export type TransactionSummary = {
  icon: string;
  /** What it does, in a few words: "Send", "Change members or rules"… */
  action: string;
  /** Sends only: the exact amount as text (null when it can't be read), what it is counted in, and what's unknown. */
  amount?: string | null;
  unit?: string;
  caveat?: string | null;
  /** Sends only: the destination the message names (a token account for SPL tokens). */
  to?: string | null;
  toTokenAccount?: boolean;
  /** True when the amount came from the proposer's note, not from chain data. */
  fromNote: boolean;
};

// A note's amount, which is a plain number: up to 9 decimals, so a small send never shows as 0.
const noteAmount = new Intl.NumberFormat("en-US", { maximumFractionDigits: 9 });

/**
 * Base units as an exact decimal with thousands separators. Integer arithmetic only: a float can't
 * hold every digit of a large amount, and the person approving must see the digits the chain moves.
 */
export function formatBaseUnits(raw: string, decimals: number) {
  const value = BigInt(raw);
  const base = 10n ** BigInt(decimals);
  const fraction = (value % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${(value / base).toLocaleString("en-US")}${fraction ? `.${fraction}` : ""}`;
}

/**
 * Plain words for one transaction, for lists. `tokens` are the vaults' balances: a plain SPL
 * `transfer` carries no mint or decimals, so its token is found by the source account it spends from.
 * While those balances are still `loading`, a token that isn't found yet is not called unknown.
 */
export function summarizeTransaction(
  m: TransactionMetadata,
  tokens: FormattedTokenBalanceWithPrice[] = [],
  options: { loading?: boolean } = {},
): TransactionSummary {
  if (m.type === TransactionType.Settings) return { icon: "i-lucide-sliders-horizontal", action: "Change members or rules", fromNote: false };
  if (m.type === TransactionType.Batch) return { icon: "i-lucide-layers", action: "Run a batch", fromNote: false };
  if (m.type !== TransactionType.Send) return { icon: "i-lucide-code-xml", action: "Run a program call", fromNote: false };

  const sol = m.assetType === TransferAssetType.SOL;
  const token = sol ? undefined : tokens.find(t => (m.from && t.address === m.from) || (m.tokenMint && t.mint === m.tokenMint));
  // Decimals from the message itself, else from the account the transfer spends (chain data either way).
  const decimals = m.decimals ?? (token && m.from && token.address === m.from ? token.decimals : undefined);
  let amount: string | null = null;
  let fromNote = false;
  if (m.raw !== undefined && decimals !== undefined) {
    amount = formatBaseUnits(m.raw, decimals);
  } else if (m.amount !== undefined) {
    // Without decimals from chain data, an amount can only have come from the proposer's note.
    amount = noteAmount.format(m.amount);
    fromNote = true;
  }
  const symbol = sol ? "SOL" : token?.symbol && token.symbol !== "UNKNOWN" ? token.symbol : null;
  const waiting = !sol && !token && !!options.loading;
  return {
    icon: "i-lucide-arrow-up-right",
    action: "Send",
    amount,
    unit: symbol ?? (amount === null || waiting ? "tokens" : amount === "1" ? "unknown token" : "unknown tokens"),
    caveat: amount === null ? (waiting ? "loading the amount…" : symbol ? "amount unknown" : "amount and token unknown") : null,
    to: m.to,
    toTokenAccount: !sol,
    fromNote,
  };
}
