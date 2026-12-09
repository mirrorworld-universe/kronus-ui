import { describe, expect, test } from "bun:test";
import { formatBaseUnits, summarizeTransaction } from "../app/utils/transaction-summary";
import { TransactionType, TransferAssetType } from "../app/utils/schemas";
import type { FormattedTokenBalanceWithPrice } from "../app/utils/token-balances";

// Synthetic accounts only: these strings are labels, not real addresses.
const SOURCE = "SyntheticSourceTokenAccount";
const DEST = "SyntheticDestination";
const MINT = "SyntheticMint";

const token = (over: Partial<FormattedTokenBalanceWithPrice> = {}): FormattedTokenBalanceWithPrice => ({
  name: "Test token", symbol: "TEST", mint: MINT, address: SOURCE, decimals: 6, amount: "0", uiAmount: 0,
  tokenProgram: "", metadata: null, tokenPrice: 0, priced: false, tokenValue: 0, ...over,
});

describe("summarizeTransaction", () => {
  test("a SOL send shows every lamport, never rounding to 0", () => {
    const s = summarizeTransaction({ type: TransactionType.Send, assetType: TransferAssetType.SOL, to: DEST, raw: "1", decimals: 9 });
    expect(s.amount).toBe("0.000000001");
    expect(s.unit).toBe("SOL");
    expect(s.to).toBe(DEST);
    expect(s.toTokenAccount).toBe(false);
    expect(s.fromNote).toBe(false);
  });

  test("a plain token transfer takes its decimals and symbol from the source account it spends", () => {
    const s = summarizeTransaction(
      { type: TransactionType.Send, assetType: TransferAssetType.SPL, from: SOURCE, to: DEST, raw: "20294000000" },
      [token()],
    );
    expect(s.amount).toBe("20,294");
    expect(s.unit).toBe("TEST");
    expect(s.toTokenAccount).toBe(true);
    expect(s.fromNote).toBe(false);
  });

  test("without a note or a matching account, the amount is unknown and nothing claims a note", () => {
    const s = summarizeTransaction({ type: TransactionType.Send, assetType: TransferAssetType.SPL, from: SOURCE, to: DEST, raw: "5" });
    expect(s.amount).toBeNull();
    expect(s.unit).toBe("tokens");
    expect(s.caveat).toBe("amount and token unknown");
    expect(s.fromNote).toBe(false);
  });

  test("an amount that only the proposer's note gives is marked as such", () => {
    const s = summarizeTransaction(
      { type: TransactionType.Send, assetType: TransferAssetType.SPL, from: "SomeOtherAccount", to: DEST, raw: "5", amount: 12.5, tokenMint: MINT },
      [token()],
    );
    expect(s.amount).toBe("12.5");
    expect(s.unit).toBe("TEST");
    expect(s.fromNote).toBe(true);
  });

  test("a token without metadata is called unknown, not UNKNOWN", () => {
    const s = summarizeTransaction(
      { type: TransactionType.Send, assetType: TransferAssetType.SPL, from: SOURCE, to: DEST, raw: "1000000" },
      [token({ symbol: "UNKNOWN" })],
    );
    expect(s.amount).toBe("1");
    expect(s.unit).toBe("unknown token");
  });

  test("a large amount keeps every digit (a float would change the last ones)", () => {
    const s = summarizeTransaction({ type: TransactionType.Send, assetType: TransferAssetType.SOL, to: DEST, raw: "18446744073709551615", decimals: 9 });
    expect(s.amount).toBe("18,446,744,073.709551615");
  });

  test("while the vaults' balances load, a token not found yet isn't called unknown", () => {
    const send = { type: TransactionType.Send, assetType: TransferAssetType.SPL, from: SOURCE, to: DEST, raw: "5" };
    const loading = summarizeTransaction(send, [], { loading: true });
    expect(loading.amount).toBeNull();
    expect(loading.unit).toBe("tokens");
    expect(loading.caveat).toBe("loading the amount…");
    expect(summarizeTransaction(send, [], { loading: false }).caveat).toBe("amount and token unknown");
  });

  test("config, batch and other transactions get plain names", () => {
    expect(summarizeTransaction({ type: TransactionType.Settings }).action).toBe("Change members or rules");
    expect(summarizeTransaction({ type: TransactionType.Batch }).action).toBe("Run a batch");
    expect(summarizeTransaction({ type: TransactionType.Arbitrary }).action).toBe("Run a program call");
  });
});

describe("formatBaseUnits", () => {
  test("drops trailing zeros and handles tokens without decimals", () => {
    expect(formatBaseUnits("1500000", 6)).toBe("1.5");
    expect(formatBaseUnits("5", 0)).toBe("5");
    expect(formatBaseUnits("0", 9)).toBe("0");
    expect(formatBaseUnits("1234567000000000", 9)).toBe("1,234,567");
  });
});
